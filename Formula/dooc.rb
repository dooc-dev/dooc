class Dooc < Formula
  desc "Compile, preview, and edit documentation"
  homepage "https://github.com/dooc-dev/dooc"
  version "0.0.46"
  version_scheme 1

  on_macos do
    on_arm do
      url "https://github.com/dooc-dev/dooc/releases/download/dooc-v0.0.46/dooc-darwin-arm64.tar.gz"
      sha256 "9b93706de007e49f2774fbba798d798078c8a38ed77f6a7d9a0f698778d13fa4"
    end
    on_intel do
      url "https://github.com/dooc-dev/dooc/releases/download/dooc-v0.0.46/dooc-darwin-x64.tar.gz"
      sha256 "2a3e3804024e73616b13c9edca7c6dbde7e91fe518fc534b5be1df89c02a2592"
    end
  end

  on_linux do
    on_arm do
      url "https://github.com/dooc-dev/dooc/releases/download/dooc-v0.0.46/dooc-linux-arm64.tar.gz"
      sha256 "c25fb3dafe1d3ae2781aa3480bf32a11fc4473c31a3685f3f24a0d78893dcef6"
    end
    on_intel do
      url "https://github.com/dooc-dev/dooc/releases/download/dooc-v0.0.46/dooc-linux-x64.tar.gz"
      sha256 "48c88a8b712cc3651bde483938bfadb89ade41eb76920c3fa166bc52214902bd"
    end
  end

  def install
    bin.install "dooc"
  end

  test do
    assert_match "usage: dooc", shell_output("#{bin}/dooc --help")
  end
end
