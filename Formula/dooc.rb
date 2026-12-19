class Dooc < Formula
  desc "Compile, preview, and edit documentation"
  homepage "https://github.com/dooc-dev/dooc"
  version "0.0.47"
  version_scheme 1

  on_macos do
    on_arm do
      url "https://github.com/dooc-dev/dooc/releases/download/dooc-v0.0.47/dooc-darwin-arm64.tar.gz"
      sha256 "ad2ff349716f62a766d1eafc73ce383fc747d71a3e97ebc1f201c51844f4e9b7"
    end
    on_intel do
      url "https://github.com/dooc-dev/dooc/releases/download/dooc-v0.0.47/dooc-darwin-x64.tar.gz"
      sha256 "33530002d7e8e97b97597f9af93fbef2629389e77db30a867fcca670a155d34f"
    end
  end

  on_linux do
    on_arm do
      url "https://github.com/dooc-dev/dooc/releases/download/dooc-v0.0.47/dooc-linux-arm64.tar.gz"
      sha256 "b0b7e69eef7bbfc3989364ebd377899891c5356e814de05008cff2d27750bd91"
    end
    on_intel do
      url "https://github.com/dooc-dev/dooc/releases/download/dooc-v0.0.47/dooc-linux-x64.tar.gz"
      sha256 "9746da48cde974d7a18460a92aa36bb754f35c89135c440fe0e3d2b8cc2593c1"
    end
  end

  def install
    bin.install "dooc"
  end

  test do
    assert_match "usage: dooc", shell_output("#{bin}/dooc --help")
  end
end
