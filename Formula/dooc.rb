class Dooc < Formula
  desc "Compile, preview, and edit documentation"
  homepage "https://github.com/dooc-dev/dooc"
  version "0.0.59"
  version_scheme 1

  on_macos do
    on_arm do
      url "https://github.com/dooc-dev/dooc/releases/download/dooc-v0.0.59/dooc-darwin-arm64.tar.gz"
      sha256 "caaa116e50113e1facfd93d5ba159c8a1ebf6def792fc13638e82082e7581226"
    end
    on_intel do
      url "https://github.com/dooc-dev/dooc/releases/download/dooc-v0.0.59/dooc-darwin-x64.tar.gz"
      sha256 "1ebe2d5e6c09a179750c131072b92c182c6b3dd9dc97bc4b3b48c4215982fb1b"
    end
  end

  on_linux do
    on_arm do
      url "https://github.com/dooc-dev/dooc/releases/download/dooc-v0.0.59/dooc-linux-arm64.tar.gz"
      sha256 "a6c73e8e6ec85a2633e170ce9569b52f8e42ebbe08e728b887d069631af0da55"
    end
    on_intel do
      url "https://github.com/dooc-dev/dooc/releases/download/dooc-v0.0.59/dooc-linux-x64.tar.gz"
      sha256 "7b1bfe6992afbdcfeedc9f0a58abd55581b13a36dfe48337b34d561991f97f16"
    end
  end

  def install
    bin.install "dooc"
  end

  test do
    assert_match "usage: dooc", shell_output("#{bin}/dooc --help")
  end
end
